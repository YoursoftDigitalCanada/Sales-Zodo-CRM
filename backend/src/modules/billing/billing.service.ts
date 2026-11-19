import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { eventBus } from '../../common/events/event-bus';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { logger } from '../../common/utils/logger';
import { bookkeepingService } from '../accounting-engine';
import { invoicesRepository } from '../invoices/invoices.repository';

const prismaAny = prisma as any;

const SUBSCRIPTION_INCLUDE = {
  client: { select: { id: true, clientName: true, primaryEmail: true, primaryPhone: true, status: true, totalRevenue: true, assignedOwnerId: true } },
  project: { select: { id: true, name: true, organizationName: true, dealStatus: true, dealValue: true, quoteId: true, contactId: true } },
} as const;
const SUBSCRIPTION_INCLUDE_RESTRICTED = {
  client: { select: { id: true, clientName: true } },
  project: { select: { id: true, name: true } },
} as const;

const INVOICE_INCLUDE = {
  client: { select: { id: true, clientName: true, primaryEmail: true, primaryPhone: true } },
  project: { select: { id: true, name: true, organizationName: true, dealStatus: true } },
  quote: { select: { id: true, quoteNumber: true, status: true, total: true } },
  items: { orderBy: { sortOrder: 'asc' as const } },
  payments: { orderBy: { paymentDate: 'desc' as const } },
} as const;

function toNumber(value: unknown): number {
  const num = Number(value || 0);
  return Number.isFinite(num) ? num : 0;
}

function planAmount(value: unknown, field: string): number {
  const raw = String(value ?? 0).trim();
  const amount = Number(raw);
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isFinite(amount)) {
    throw new BadRequestError(`${field} must be a non-negative amount with at most two decimal places`, ErrorCodes.VALIDATION_FAILED);
  }
  return amount;
}

function planSeatLimit(value: unknown): number | null {
  if (value === '' || value == null) return null;
  const seats = Number(value);
  if (!Number.isInteger(seats) || seats < 1) {
    throw new BadRequestError('Seat limit must be a positive whole number', ErrorCodes.VALIDATION_FAILED);
  }
  return seats;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function addMonths(date: Date, months: number): Date {
  const next = new Date(date);
  next.setMonth(next.getMonth() + months);
  return next;
}

function normalizeCycle(value: unknown): 'MONTHLY' | 'ANNUAL' {
  return String(value || 'MONTHLY').toUpperCase().startsWith('ANNUAL') ? 'ANNUAL' : 'MONTHLY';
}

function normalizeSubscriptionStatus(value: unknown): string {
  const normalized = String(value || 'ACTIVE').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const allowed = new Set(['TRIAL', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'CANCELLED', 'EXPIRED', 'PENDING_PAYMENT', 'PENDING']);
  return allowed.has(normalized) ? normalized : 'ACTIVE';
}

function normalizeInvoiceStatus(value: unknown): string {
  const normalized = String(value || 'DRAFT').trim().toUpperCase().replace(/[\s-]+/g, '_');
  const allowed = new Set(['DRAFT', 'SENT', 'PAID', 'PARTIALLY_PAID', 'OVERDUE', 'CANCELLED', 'VIEWED']);
  return allowed.has(normalized) ? normalized : 'DRAFT';
}

function paymentContribution(payment: Record<string, any>): number {
  const status = String(payment.status || 'SUCCESSFUL').toUpperCase();
  if (status === 'SUCCESSFUL') return toNumber(payment.amount);
  if (status === 'PARTIALLY_REFUNDED') {
    return Math.max(toNumber(payment.amount) - toNumber(payment.refundAmount), 0);
  }
  return 0;
}

function latestContributingPaymentDate(payments: Record<string, any>[]): Date | null {
  return payments.reduce<Date | null>((latest, payment) => {
    if (paymentContribution(payment) <= 0 || !payment.paymentDate) return latest;
    const paymentDate = new Date(payment.paymentDate);
    if (Number.isNaN(paymentDate.getTime())) return latest;
    return !latest || paymentDate > latest ? paymentDate : latest;
  }, null);
}

function firstDefined(...values: unknown[]): unknown {
  return values.find((value) => value !== undefined);
}

function nullableId(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || String(value).trim() === '') return null;
  return String(value).trim();
}

export class BillingService {
  private proposalHandlerInitialized = false;

  initializeProposalAcceptedHandler() {
    if (this.proposalHandlerInitialized) return;
    this.proposalHandlerInitialized = true;
    eventBus.on('proposal.accepted', async (event) => {
      try {
        const tenant = await prisma.tenant.findFirst({
          where: { id: event.tenantId },
          select: { settings: true },
        });
        const settings = tenant?.settings && typeof tenant.settings === 'object' && !Array.isArray(tenant.settings)
          ? tenant.settings as Record<string, unknown>
          : {};
        const billing = settings.billing && typeof settings.billing === 'object' && !Array.isArray(settings.billing)
          ? settings.billing as Record<string, unknown>
          : {};
        if (billing.autoCreateSubscriptionOnProposalAccepted !== true) return;

        const pricingPlanId = typeof billing.proposalAcceptedPricingPlanId === 'string'
          ? billing.proposalAcceptedPricingPlanId.trim()
          : '';
        if (!pricingPlanId) throw new Error('Proposal subscription automation requires a pricing plan');
        const plan = await prisma.pricingPlan.findFirst({
          where: { id: pricingPlanId, tenantId: event.tenantId, isActive: true },
        });
        if (!plan) throw new Error('Configured proposal subscription pricing plan is unavailable');

        const deal = await prisma.project.findFirst({
          where: {
            tenantId: event.tenantId,
            OR: [
              { quoteId: event.quoteId },
              ...(event.leadId ? [{ leadId: event.leadId }] : []),
            ],
          },
          orderBy: { updatedAt: 'desc' },
        });
        if (!deal?.clientId) return;
        await this.createSubscription(event.tenantId, {
          clientId: deal.clientId,
          projectId: deal.id,
          quoteId: event.quoteId,
          contactId: (deal as any).contactId || null,
          pricingPlanId: plan.id,
          planName: plan.planName,
          billingCycle: 'MONTHLY',
          status: 'TRIAL',
          ownerId: (deal as any).dealOwnerId || (deal as any).salesRepId || event.salesRepId || null,
          notes: `Created from accepted proposal ${event.quoteNumber}.`,
        }, event.ownerUserId);
      } catch (error) {
        logger.error('[Billing] Proposal accepted automation failed', {
          tenantId: event.tenantId,
          proposalId: event.proposalId,
          quoteId: event.quoteId,
          leadId: event.leadId,
          error: (error as Error)?.message || String(error),
        });
        activityLogger.log({
          tenantId: event.tenantId,
          entityType: 'Proposal',
          entityId: event.proposalId,
          action: 'UPDATE',
          module: 'billing',
          description: 'Billing automation failed after proposal acceptance. Subscription/invoice needs review.',
          metadata: { quoteId: event.quoteId, leadId: event.leadId, error: (error as Error)?.message || String(error) },
        });
        throw error;
      }
    }, 'billing.proposal-accepted');
  }

  private async generateNumber(tenantId: string, model: 'subscription' | 'invoice' | 'payment', database: any = prismaAny) {
    const year = new Date().getFullYear();
    const config = {
      subscription: { prefix: `SUB-${year}-`, table: 'customerSubscription', field: 'subscriptionNumber' },
      invoice: { prefix: `INV-${year}-`, table: 'invoice', field: 'invoiceNumber' },
      payment: { prefix: `PAY-${year}-`, table: 'invoicePayment', field: 'reference' },
    }[model];
    const latest = await database[config.table].findFirst({
      where: { tenantId, [config.field]: { startsWith: config.prefix } },
      orderBy: { [config.field]: 'desc' },
      select: { [config.field]: true },
    });
    const current = String(latest?.[config.field] || '').replace(config.prefix, '');
    const next = (Number.parseInt(current, 10) || 0) + 1;
    return `${config.prefix}${String(next).padStart(4, '0')}`;
  }

  private calculateBilling(input: Record<string, any>, plan?: Record<string, any> | null) {
    const cycle = normalizeCycle(input.billingCycle);
    const seats = Number(input.seats ?? 1);
    if (!Number.isInteger(seats) || seats < 1) throw new BadRequestError('Seats must be a positive whole number', ErrorCodes.VALIDATION_FAILED);
    const setupFee = toNumber(input.setupFee ?? plan?.setupFee);
    const subscriptionAmount = toNumber(input.subscriptionAmount ?? (cycle === 'ANNUAL' ? plan?.annualPrice : plan?.monthlyPrice) ?? input.mrr);
    const discount = toNumber(input.discountAmount ?? input.discount);
    const taxRate = toNumber(input.taxRate);
    const taxable = Math.max(setupFee + subscriptionAmount - discount, 0);
    const tax = (taxable * taxRate) / 100;
    const total = taxable + tax;
    const mrr = toNumber(input.mrr || (cycle === 'ANNUAL' ? subscriptionAmount / 12 : subscriptionAmount));
    const arr = toNumber(input.arr || (cycle === 'ANNUAL' ? subscriptionAmount : mrr * 12));
    return { cycle, seats, setupFee, subscriptionAmount, discount, taxRate, tax, total, mrr, arr };
  }

  async listPricingPlans(tenantId: string, query: Record<string, any> = {}) {
    return prismaAny.pricingPlan.findMany({
      where: {
        tenantId,
        ...(query.active === 'true' ? { isActive: true } : query.active === 'false' ? { isActive: false } : {}),
      },
      orderBy: [{ isActive: 'desc' }, { monthlyPrice: 'asc' }],
    });
  }

  async upsertPricingPlan(tenantId: string, data: Record<string, any>) {
    const planName = String(data.planName || '').trim();
    if (!planName) throw new BadRequestError('Plan name is required', ErrorCodes.VALIDATION_FAILED);
    const existing = await prismaAny.pricingPlan.findFirst({ where: { tenantId, planName: { equals: planName, mode: 'insensitive' } }, select: { id: true } });
    if (existing) throw new BadRequestError('A pricing plan with this name already exists', ErrorCodes.VALIDATION_FAILED);
    return prismaAny.pricingPlan.create({
      data: {
        tenantId, planName,
        monthlyPrice: planAmount(data.monthlyPrice, 'Monthly price'),
        annualPrice: planAmount(data.annualPrice, 'Annual price'),
        setupFee: planAmount(data.setupFee, 'Setup fee'),
        seatLimit: planSeatLimit(data.seatLimit),
        includedFeatures: Array.isArray(data.includedFeatures) ? data.includedFeatures : String(data.includedFeatures || '').split(',').map((item) => item.trim()).filter(Boolean),
        isActive: data.isActive !== false,
      },
    });
  }

  async updatePricingPlan(id: string, tenantId: string, data: Record<string, any>) {
    const existing = await prismaAny.pricingPlan.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundError('Pricing plan not found', ErrorCodes.RESOURCE_NOT_FOUND);
    if (data.planName !== undefined) {
      const planName = String(data.planName).trim();
      if (!planName) throw new BadRequestError('Plan name is required', ErrorCodes.VALIDATION_FAILED);
      const duplicate = await prismaAny.pricingPlan.findFirst({ where: { tenantId, id: { not: id }, planName: { equals: planName, mode: 'insensitive' } }, select: { id: true } });
      if (duplicate) throw new BadRequestError('A pricing plan with this name already exists', ErrorCodes.VALIDATION_FAILED);
    }
    return prismaAny.pricingPlan.update({
      where: { id },
      data: {
        ...(data.planName !== undefined && { planName: String(data.planName).trim() }),
        ...(data.monthlyPrice !== undefined && { monthlyPrice: planAmount(data.monthlyPrice, 'Monthly price') }),
        ...(data.annualPrice !== undefined && { annualPrice: planAmount(data.annualPrice, 'Annual price') }),
        ...(data.setupFee !== undefined && { setupFee: planAmount(data.setupFee, 'Setup fee') }),
        ...(data.seatLimit !== undefined && { seatLimit: planSeatLimit(data.seatLimit) }),
        ...(data.includedFeatures !== undefined && { includedFeatures: Array.isArray(data.includedFeatures) ? data.includedFeatures : String(data.includedFeatures || '').split(',').map((item) => item.trim()).filter(Boolean) }),
        ...(data.isActive !== undefined && { isActive: Boolean(data.isActive) }),
      },
    });
  }

  private async resolveSubscriptionLinks(
    tenantId: string,
    data: Record<string, any>,
    current: Record<string, any> | null = null,
    database: any = prismaAny,
  ) {
    const requestedClientId = nullableId(firstDefined(data.clientId, data.accountId, data.organizationId));
    const requestedProjectId = nullableId(firstDefined(data.projectId, data.dealId));
    const requestedContactId = nullableId(data.contactId);
    const requestedOwnerId = nullableId(firstDefined(data.ownerId, data.accountManagerId));
    const requestedPricingPlanId = nullableId(data.pricingPlanId);

    const clientId = requestedClientId === undefined ? current?.clientId : requestedClientId;
    const projectId = requestedProjectId === undefined ? current?.projectId : requestedProjectId;
    const contactId = requestedContactId === undefined ? current?.contactId : requestedContactId;
    const pricingPlanId = requestedPricingPlanId === undefined ? current?.pricingPlanId : requestedPricingPlanId;

    let requestedQuoteId = nullableId(data.quoteId);
    if (requestedQuoteId === undefined && data.proposalId !== undefined) {
      const proposalId = nullableId(data.proposalId);
      if (proposalId) {
        const proposal = await database.proposal.findFirst({
          where: { id: proposalId, tenantId },
          select: { quoteId: true },
        });
        if (!proposal) throw new NotFoundError('Proposal not found', ErrorCodes.RESOURCE_NOT_FOUND);
        requestedQuoteId = proposal.quoteId;
      } else {
        requestedQuoteId = null;
      }
    }
    const quoteId = requestedQuoteId === undefined ? current?.quoteId : requestedQuoteId;

    let ownerId = requestedOwnerId === undefined ? current?.ownerId : requestedOwnerId;
    if (!clientId) throw new BadRequestError('Subscription must have an Account', ErrorCodes.VALIDATION_FAILED);

    const client = await database.client.findFirst({ where: { id: clientId, tenantId }, select: { id: true } });
    if (!client) throw new NotFoundError('Account not found', ErrorCodes.RESOURCE_NOT_FOUND);

    if (contactId) {
      const contact = await database.contact.findFirst({
        where: { id: contactId, tenantId },
        select: { id: true, companyId: true },
      });
      if (!contact) throw new NotFoundError('Contact not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (contact.companyId && contact.companyId !== clientId) {
        throw new BadRequestError('Contact does not belong to the selected Account', ErrorCodes.VALIDATION_FAILED);
      }
    }

    if (projectId) {
      const project = await database.project.findFirst({
        where: { id: projectId, tenantId },
        select: { id: true, clientId: true },
      });
      if (!project) throw new NotFoundError('Deal not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (project.clientId && project.clientId !== clientId) {
        throw new BadRequestError('Deal does not belong to the selected Account', ErrorCodes.VALIDATION_FAILED);
      }
    }

    if (quoteId) {
      const quote = await database.quote.findFirst({
        where: { id: quoteId, tenantId },
        select: { id: true, clientId: true },
      });
      if (!quote) throw new NotFoundError('Proposal quote not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (quote.clientId && quote.clientId !== clientId) {
        throw new BadRequestError('Proposal quote does not belong to the selected Account', ErrorCodes.VALIDATION_FAILED);
      }
    }

    if (ownerId) {
      const owner = await database.employee.findFirst({
        where: {
          tenantId,
          OR: [{ id: ownerId }, { userId: ownerId }],
        },
        select: { id: true },
      });
      if (!owner) throw new NotFoundError('Account owner not found', ErrorCodes.RESOURCE_NOT_FOUND);
      ownerId = owner.id;
    }

    let plan = null;
    if (pricingPlanId) {
      plan = await database.pricingPlan.findFirst({ where: { id: pricingPlanId, tenantId } });
      if (!plan) throw new NotFoundError('Pricing plan not found', ErrorCodes.RESOURCE_NOT_FOUND);
    } else if (data.planName) {
      plan = await database.pricingPlan.findFirst({ where: { tenantId, planName: data.planName } });
    }

    return { clientId, projectId, contactId, quoteId, ownerId, pricingPlanId, plan };
  }

  async listSubscriptions(tenantId: string, query: Record<string, any> = {}, accessWhere?: Record<string, unknown>, restricted = false) {
    await this.markPastDueSubscriptions(tenantId);
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 50);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestError('Page and limit must be positive whole numbers (limit at most 100)', ErrorCodes.VALIDATION_FAILED);
    }
    const search = typeof query.search === 'string' ? query.search.trim().slice(0, 200) : '';
    const renewalFrom = query.renewalFrom ? new Date(String(query.renewalFrom)) : null;
    const renewalTo = query.renewalTo ? new Date(String(query.renewalTo)) : null;
    if ((renewalFrom && Number.isNaN(renewalFrom.getTime())) || (renewalTo && Number.isNaN(renewalTo.getTime())) || (renewalFrom && renewalTo && renewalFrom > renewalTo)) {
      throw new BadRequestError('Enter a valid renewal date range', ErrorCodes.VALIDATION_FAILED);
    }
    const where: Record<string, any> = {
      tenantId,
      ...(query.clientId ? { clientId: query.clientId } : {}),
      ...(query.status && query.status !== 'all' ? { status: normalizeSubscriptionStatus(query.status) } : {}),
      ...(query.plan && query.plan !== 'all' ? { planName: query.plan } : {}),
      ...(query.ownerId && query.ownerId !== 'all' ? { ownerId: query.ownerId } : {}),
      ...(search ? { OR: [
        { subscriptionNumber: { contains: search, mode: 'insensitive' } },
        { planName: { contains: search, mode: 'insensitive' } },
        { client: { is: { clientName: { contains: search, mode: 'insensitive' } } } },
        { project: { is: { organizationName: { contains: search, mode: 'insensitive' } } } },
      ] } : {}),
      ...(renewalFrom || renewalTo ? {
        renewalDate: {
          ...(renewalFrom ? { gte: renewalFrom } : {}),
          ...(renewalTo ? { lte: renewalTo } : {}),
        },
      } : {}),
    };
    if (accessWhere) where.AND = [accessWhere];
    const activeWhere = { ...where, AND: [...(where.AND || []), { status: { notIn: ['CANCELLED', 'EXPIRED'] } }] };
    const now = new Date();
    const nextMonth = addDays(now, 30);
    const renewalWhere = { ...activeWhere, AND: [...activeWhere.AND, { renewalDate: { gte: now, lte: nextMonth } }] };
    const [data, count, sums, renewals] = await Promise.all([
      prisma.customerSubscription.findMany({
        where,
        include: restricted ? SUBSCRIPTION_INCLUDE_RESTRICTED : SUBSCRIPTION_INCLUDE,
        orderBy: [{ renewalDate: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.customerSubscription.count({ where }),
      prisma.customerSubscription.aggregate({ where: activeWhere, _sum: { mrr: true, arr: true } }),
      prisma.customerSubscription.count({ where: renewalWhere }),
    ]);
    return {
      data,
      totals: { count, mrr: toNumber(sums._sum.mrr), arr: toNumber(sums._sum.arr), renewals },
      pagination: { page, limit, totalPages: Math.ceil(count / limit), hasNextPage: page * limit < count },
    };
  }

  async getSubscription(id: string, tenantId: string, invoiceAccess?: Record<string, unknown>, paymentAccess?: Record<string, unknown>, includeRenewalTasks = true) {
    const subscription = await prisma.customerSubscription.findFirst({
      where: { id, tenantId },
      include: includeRenewalTasks ? SUBSCRIPTION_INCLUDE : SUBSCRIPTION_INCLUDE_RESTRICTED,
    });
    if (!subscription) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const [invoice, payments, renewalTasks] = await Promise.all([
      (subscription as any).invoiceId ? prisma.invoice.findFirst({ where: { AND: [{ id: (subscription as any).invoiceId, tenantId }, invoiceAccess || { tenantId }] }, include: INVOICE_INCLUDE }) : null,
      prisma.invoicePayment.findMany({ where: { AND: [{ tenantId, clientId: subscription.clientId }, paymentAccess || { tenantId }] }, orderBy: { paymentDate: 'desc' }, take: 50 }),
      includeRenewalTasks ? prisma.task.findMany({ where: { tenantId, referenceDoctype: 'SubscriptionAutomation', referenceDocname: { contains: subscription.id } }, orderBy: { dueDate: 'asc' }, take: 20 }) : [],
    ]);
    return { ...subscription, invoice, payments, renewalTasks };
  }

  async createSubscription(tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const startDate = data.startDate ? new Date(data.startDate) : new Date();
    const cycle = normalizeCycle(data.billingCycle);
    const renewalDate = data.renewalDate ? new Date(data.renewalDate) : addMonths(startDate, cycle === 'ANNUAL' ? 12 : 1);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(renewalDate.getTime()) || renewalDate <= startDate) {
      throw new BadRequestError('Subscription renewal date must be after a valid start date', ErrorCodes.VALIDATION_FAILED);
    }
    let created = false;
    const subscription = await prisma.$transaction(async (tx) => {
      const links = await this.resolveSubscriptionLinks(tenantId, data, null, tx);
      const existing = links.projectId
        ? await tx.customerSubscription.findFirst({ where: { tenantId, clientId: links.clientId, projectId: links.projectId } })
        : null;
      if (existing) return existing;

      const calc = this.calculateBilling(data, links.plan);
      if (links.plan && !links.plan.isActive) {
        throw new BadRequestError('Pricing plan is inactive', ErrorCodes.VALIDATION_FAILED);
      }
      if (links.plan?.seatLimit != null && calc.seats > links.plan.seatLimit) {
        throw new BadRequestError('Seats exceed the pricing plan limit', ErrorCodes.VALIDATION_FAILED);
      }
      const next = await tx.customerSubscription.create({
        data: {
          tenantId,
          subscriptionNumber: data.subscriptionNumber || await this.generateNumber(tenantId, 'subscription', tx),
          clientId: links.clientId,
          projectId: links.projectId || null,
          contactId: links.contactId || null,
          quoteId: links.quoteId || null,
          pricingPlanId: links.plan?.id || links.pricingPlanId || null,
          planName: links.plan?.planName || data.planName || 'Custom subscription',
          billingCycle: calc.cycle,
          status: normalizeSubscriptionStatus(data.status || 'TRIAL'),
          mrr: calc.mrr,
          arr: calc.arr,
          seats: calc.seats,
          setupFee: calc.setupFee,
          discountAmount: calc.discount,
          taxRate: calc.taxRate,
          paymentTerms: data.paymentTerms || 'Due on receipt',
          ownerId: links.ownerId || null,
          createdById: data.createdById || null,
          startDate,
          renewalDate,
          notes: data.notes || null,
        } as any,
        include: SUBSCRIPTION_INCLUDE,
      });
      const accountUpdate = await tx.client.updateMany({
        where: { id: links.clientId, tenantId },
        data: { status: 'ACTIVE', lifecycleStage: 'ONBOARDING' },
      });
      if (accountUpdate.count !== 1) throw new NotFoundError('Account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      await this.ensureFirstInvoice(tenantId, next as any, actorUserId, tx, false);
      await this.ensureOnboardingTask(tenantId, next as any, actorUserId, tx, false);
      created = true;
      return next;
    });

    if (created) {
      activityLogger.log({ tenantId, entityType: 'CustomerSubscription', entityId: subscription.id, action: 'CREATE', module: 'billing', description: 'Subscription created', userId: actorUserId });
    }
    return this.getSubscription(subscription.id, tenantId);
  }

  async updateSubscription(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.customerSubscription.findFirst({ where: { id, tenantId } });
      if (!current) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const startDate = data.startDate !== undefined ? new Date(data.startDate) : new Date(current.startDate);
      const renewalDate = data.renewalDate !== undefined ? new Date(data.renewalDate) : new Date(current.renewalDate);
      if (Number.isNaN(startDate.getTime()) || Number.isNaN(renewalDate.getTime()) || renewalDate <= startDate) {
        throw new BadRequestError('Subscription renewal date must be after a valid start date', ErrorCodes.VALIDATION_FAILED);
      }
      const links = await this.resolveSubscriptionLinks(tenantId, data, current as any, tx);
      const calc = this.calculateBilling({ ...current, ...data }, links.plan);
      if (data.pricingPlanId !== undefined && links.plan && !links.plan.isActive) {
        throw new BadRequestError('Pricing plan is inactive', ErrorCodes.VALIDATION_FAILED);
      }
      if ((data.seats !== undefined || data.pricingPlanId !== undefined) && links.plan?.seatLimit != null && calc.seats > links.plan.seatLimit) {
        throw new BadRequestError('Seats exceed the pricing plan limit', ErrorCodes.VALIDATION_FAILED);
      }
      const result = await tx.customerSubscription.updateMany({
        where: { id, tenantId },
        data: {
          ...(['clientId', 'accountId', 'organizationId'].some((key) => data[key] !== undefined) && { clientId: links.clientId }),
          ...(['projectId', 'dealId'].some((key) => data[key] !== undefined) && { projectId: links.projectId || null }),
          ...(data.contactId !== undefined && { contactId: links.contactId || null }),
          ...(['quoteId', 'proposalId'].some((key) => data[key] !== undefined) && { quoteId: links.quoteId || null }),
          ...(data.pricingPlanId !== undefined && { pricingPlanId: links.plan?.id || links.pricingPlanId || null }),
          ...(data.planName !== undefined && { planName: data.planName }),
          ...(data.billingCycle !== undefined && { billingCycle: calc.cycle }),
          ...(data.status !== undefined && { status: normalizeSubscriptionStatus(data.status) }),
          mrr: calc.mrr,
          arr: calc.arr,
          seats: calc.seats,
          setupFee: calc.setupFee,
          discountAmount: calc.discount,
          taxRate: calc.taxRate,
          ...(data.paymentTerms !== undefined && { paymentTerms: data.paymentTerms || null }),
          ...(['ownerId', 'accountManagerId'].some((key) => data[key] !== undefined) && { ownerId: links.ownerId || null }),
          ...(data.startDate !== undefined && { startDate: new Date(data.startDate) }),
          ...(data.renewalDate !== undefined && { renewalDate: new Date(data.renewalDate) }),
          ...(data.cancelledAt !== undefined && { cancelledAt: data.cancelledAt ? new Date(data.cancelledAt) : null }),
          ...(data.notes !== undefined && { notes: data.notes || null }),
        } as any,
      });
      if (result.count !== 1) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const next = await tx.customerSubscription.findFirst({ where: { id, tenantId }, include: SUBSCRIPTION_INCLUDE });
      if (!next) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
      return next;
    });
    activityLogger.log({ tenantId, entityType: 'CustomerSubscription', entityId: id, action: 'UPDATE', module: 'billing', description: 'Subscription updated', userId: actorUserId });
    return updated;
  }

  async setSubscriptionStatus(id: string, tenantId: string, status: 'PAUSED' | 'CANCELLED' | 'ACTIVE', actorUserId?: string) {
    const data: Record<string, any> = { status };
    if (status === 'PAUSED') data.pausedAt = new Date();
    if (status === 'CANCELLED') data.cancelledAt = new Date();
    if (status === 'ACTIVE') {
      data.pausedAt = null;
      data.cancelledAt = null;
      data.activatedAt = new Date();
    }
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.customerSubscription.updateMany({ where: { id, tenantId }, data });
      if (result.count !== 1) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const next = await tx.customerSubscription.findFirst({ where: { id, tenantId }, include: SUBSCRIPTION_INCLUDE });
      if (!next) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
      return next;
    });
    activityLogger.log({ tenantId, entityType: 'CustomerSubscription', entityId: id, action: 'STATUS_CHANGE', module: 'billing', description: `Subscription ${status.toLowerCase()}`, userId: actorUserId });
    return updated;
  }

  async listInvoices(tenantId: string, query: Record<string, any> = {}, accessWhere?: Record<string, unknown>) {
    return prisma.invoice.findMany({
      where: {
        tenantId,
        ...(query.status && query.status !== 'all' ? { status: normalizeInvoiceStatus(query.status) } : {}),
        ...(query.clientId ? { clientId: query.clientId } : {}),
        ...(accessWhere ? { AND: [accessWhere] } : {}),
      } as any,
      include: INVOICE_INCLUDE,
      orderBy: { issueDate: 'desc' },
      take: Number(query.limit || 300),
    });
  }

  async createInvoice(
    tenantId: string,
    data: Record<string, any>,
    actorUserId?: string,
    database: any = prismaAny,
    logActivity = true,
  ) {
    const clientId = data.clientId || data.accountId;
    if (!clientId) throw new BadRequestError('Invoice must have an Account', ErrorCodes.VALIDATION_FAILED);
    const calc = this.calculateBilling(data);
    const invoice = await database.invoice.create({
      data: {
        tenantId,
        invoiceNumber: data.invoiceNumber || await this.generateNumber(tenantId, 'invoice', database),
        clientId,
        projectId: data.projectId || data.dealId || null,
        quoteId: data.quoteId || data.proposalId || null,
        status: normalizeInvoiceStatus(data.status || 'DRAFT') as any,
        issueDate: data.invoiceDate ? new Date(data.invoiceDate) : data.issueDate ? new Date(data.issueDate) : new Date(),
        dueDate: data.dueDate ? new Date(data.dueDate) : addDays(new Date(), 14),
        currency: data.currency || 'CAD',
        subtotal: calc.setupFee + calc.subscriptionAmount,
        taxRate: calc.taxRate,
        taxAmount: calc.tax,
        discountAmount: calc.discount,
        total: calc.total,
        amountPaid: 0,
        amountDue: calc.total,
        notes: [data.notes, data.subscriptionId ? `Subscription:${data.subscriptionId}` : null].filter(Boolean).join('\n'),
        terms: data.paymentTerms || data.terms || 'Due on receipt',
        createdById: data.createdById || null,
        items: {
          create: [
            ...(calc.setupFee > 0 ? [{ tenantId, description: 'Sales CRM setup fee', quantity: 1, unitPrice: calc.setupFee, amount: calc.setupFee, sortOrder: 0 }] : []),
            { tenantId, description: `Sales CRM ${calc.cycle.toLowerCase()} subscription`, quantity: 1, unitPrice: calc.subscriptionAmount, amount: calc.subscriptionAmount, sortOrder: 1 },
          ],
        },
      } as any,
      include: INVOICE_INCLUDE,
    });
    if (data.subscriptionId) {
      await database.customerSubscription.updateMany({ where: { id: data.subscriptionId, tenantId }, data: { invoiceId: invoice.id } });
    }
    if (logActivity) {
      activityLogger.log({ tenantId, entityType: 'Invoice', entityId: invoice.id, action: 'CREATE', module: 'billing', description: `Invoice ${invoice.invoiceNumber} created`, userId: actorUserId });
    }
    return invoice;
  }

  async markInvoiceSent(id: string, tenantId: string, actorUserId?: string) {
    const invoice = await prisma.invoice.update({ where: { id_tenantId: { id, tenantId } }, data: { status: 'SENT', sentAt: new Date() }, include: INVOICE_INCLUDE });
    activityLogger.log({ tenantId, entityType: 'Invoice', entityId: id, action: 'STATUS_CHANGE', module: 'billing', description: `Invoice ${invoice.invoiceNumber} marked sent`, userId: actorUserId });
    return invoice;
  }

  async markInvoicePaid(id: string, tenantId: string, data: Record<string, any> = {}, actorUserId?: string) {
    const invoice = await prisma.invoice.findFirst({ where: { id, tenantId }, include: INVOICE_INCLUDE });
    if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const balance = toNumber((invoice as any).amountDue);
    const amount = toNumber(data.amount || balance);
    return this.recordPayment(tenantId, { ...data, invoiceId: id, clientId: invoice.clientId, amount, paymentDate: data.paymentDate || new Date() }, actorUserId);
  }

  async listPayments(tenantId: string, query: Record<string, any> = {}, accessWhere?: Record<string, unknown>) {
    return prisma.invoicePayment.findMany({
      where: {
        tenantId,
        ...(query.clientId ? { clientId: query.clientId } : {}),
        ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
        ...(query.status ? { status: String(query.status).toUpperCase() } : {}),
        ...(accessWhere ? { AND: [accessWhere] } : {}),
      },
      include: {
        invoice: { select: { id: true, invoiceNumber: true, total: true, amountDue: true, status: true, projectId: true, quoteId: true } },
        client: { select: { id: true, clientName: true, primaryEmail: true } },
        project: { select: { id: true, name: true, organizationName: true } },
      },
      orderBy: { paymentDate: 'desc' },
      take: Number(query.limit || 300),
    });
  }

  async getPayment(id: string, tenantId: string) {
    const payment = await prisma.invoicePayment.findFirst({
      where: { id, tenantId },
      include: {
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            total: true,
            amountPaid: true,
            amountDue: true,
            status: true,
            currency: true,
            projectId: true,
            quoteId: true,
          },
        },
        client: { select: { id: true, clientName: true, primaryEmail: true, primaryPhone: true } },
        project: { select: { id: true, name: true, organizationName: true } },
      },
    });
    if (!payment) throw new NotFoundError('Payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return payment;
  }

  private async assertPaymentIsEditable(paymentId: string, tenantId: string, database: any = prismaAny) {
    const transaction = await database.bookkeepingTransaction.findFirst({
      where: { tenantId, sourceType: 'INVOICE_PAYMENT', sourceId: paymentId },
      select: { id: true, status: true, isReconciled: true },
    });
    if (transaction && (transaction.isReconciled || String(transaction.status).toUpperCase() === 'RECONCILED')) {
      throw new BadRequestError(
        'Unreconcile the related bookkeeping transaction before editing or voiding this payment.',
        ErrorCodes.INVALID_INPUT,
      );
    }
  }

  private async runSerializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const maxAttempts = 3;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        const isConflict = Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2034');
        if (!isConflict || attempt === maxAttempts) throw error;
      }
    }
    throw new Error('Unable to complete billing transaction');
  }

  private async recalculateInvoiceFromPayments(invoiceId: string, tenantId: string, tx: any = prisma) {
    const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, tenantId } });
    if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const payments = await tx.invoicePayment.findMany({ where: { invoiceId, tenantId } });
    const amountPaid = payments.reduce(
      (sum: number, payment: Record<string, any>) => sum + paymentContribution(payment),
      0,
    );
    const total = toNumber(invoice.total);
    const amountDue = Math.max(total - amountPaid, 0);
    const status = amountDue === 0 ? 'PAID' : amountPaid > 0 ? 'PARTIALLY_PAID' : 'SENT';
    const paidAt = amountDue === 0 ? latestContributingPaymentDate(payments) || invoice.paidAt || new Date() : null;
    return tx.invoice.update({
      where: { id_tenantId: { id: invoiceId, tenantId } },
      data: {
        amountPaid,
        amountDue,
        status,
        paidAt,
      },
    });
  }

  async updatePayment(id: string, tenantId: string, data: Record<string, any>, actorUserId?: string) {
    await bookkeepingService.setupIfEmpty(tenantId);
    const transition = await this.runSerializable(async (tx) => {
      const payment = await tx.invoicePayment.findFirst({
        where: { id, tenantId },
        include: { invoice: true },
      });
      if (!payment) throw new NotFoundError('Payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (!payment.invoiceId || !payment.invoice) {
        throw new BadRequestError('Only invoice-linked payments can be edited', ErrorCodes.INVALID_INPUT);
      }
      await this.assertPaymentIsEditable(id, tenantId, tx);

      const status = String(payment.status || 'SUCCESSFUL').toUpperCase();
      if (!['SUCCESSFUL', 'PARTIALLY_REFUNDED'].includes(status)) {
        throw new BadRequestError('Voided, failed, or refunded payments cannot be edited', ErrorCodes.INVALID_INPUT);
      }

      const amount = toNumber(data.amount);
      if (amount <= 0) throw new BadRequestError('Payment amount must be greater than zero', ErrorCodes.VALIDATION_FAILED);
      if (status === 'PARTIALLY_REFUNDED' && amount <= toNumber(payment.refundAmount)) {
        throw new BadRequestError('Payment amount must exceed the refunded amount', ErrorCodes.VALIDATION_FAILED);
      }

      const otherPayments = await tx.invoicePayment.findMany({
        where: { tenantId, invoiceId: payment.invoiceId, id: { not: id } },
      });
      const otherPaid = otherPayments.reduce(
        (sum: number, row: Record<string, any>) => sum + paymentContribution(row),
        0,
      );
      const available = Math.max(toNumber(payment.invoice.total) - otherPaid, 0);
      const contribution = status === 'PARTIALLY_REFUNDED'
        ? Math.max(amount - toNumber(payment.refundAmount), 0)
        : amount;
      if (contribution > available) {
        throw new BadRequestError('Payment cannot exceed the remaining invoice balance', ErrorCodes.VALIDATION_FAILED);
      }

      const previousContribution = paymentContribution(payment as any);
      const updateResult = await tx.invoicePayment.updateMany({
        where: { id, tenantId },
        data: {
          amount,
          paymentMethod: String(data.paymentMethod).toUpperCase() as any,
          paymentDate: data.paymentDate ? new Date(data.paymentDate) : payment.paymentDate,
          reference: data.reference ?? null,
          notes: data.notes ?? null,
        },
      });
      if (updateResult.count !== 1) throw new NotFoundError('Payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
      const next = await tx.invoicePayment.findFirst({ where: { id, tenantId } });
      if (!next) throw new NotFoundError('Payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
      await this.recalculateInvoiceFromPayments(payment.invoiceId!, tenantId, tx);
      const delta = paymentContribution(next as any) - previousContribution;
      if (delta !== 0) {
        const clientUpdate = await tx.client.updateMany({
          where: { id: payment.clientId, tenantId },
          data: { totalRevenue: { increment: delta } },
        });
        if (clientUpdate.count !== 1) throw new NotFoundError('Account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      await bookkeepingService.syncInvoicePayment(tenantId, id, tx);
      return { next, payment, amount };
    });

    activityLogger.log({
      tenantId,
      entityType: 'InvoicePayment',
      entityId: id,
      action: 'UPDATE',
      module: 'payments',
      description: `Payment ${transition.payment.paymentNumber || id} updated`,
      userId: actorUserId,
      metadata: { invoiceId: transition.payment.invoiceId, previousAmount: toNumber(transition.payment.amount), amount: transition.amount },
    });
    return this.getPayment(transition.next.id, tenantId);
  }

  async voidPayment(id: string, tenantId: string, actorUserId?: string) {
    await bookkeepingService.setupIfEmpty(tenantId);
    const transition = await this.runSerializable(async (tx) => {
      const payment = await tx.invoicePayment.findFirst({
        where: { id, tenantId },
        include: { invoice: true },
      });
      if (!payment) throw new NotFoundError('Payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (!payment.invoiceId) throw new BadRequestError('Only invoice-linked payments can be voided', ErrorCodes.INVALID_INPUT);
      await this.assertPaymentIsEditable(id, tenantId, tx);
      if (String(payment.status).toUpperCase() === 'VOIDED') return { payment, alreadyVoided: true };

      const previousContribution = paymentContribution(payment as any);
      const updateResult = await tx.invoicePayment.updateMany({
        where: { id, tenantId },
        data: { status: 'VOIDED', voidedAt: new Date() },
      });
      if (updateResult.count !== 1) throw new NotFoundError('Payment not found', ErrorCodes.RESOURCE_NOT_FOUND);
      await this.recalculateInvoiceFromPayments(payment.invoiceId!, tenantId, tx);
      if (previousContribution !== 0) {
        const clientUpdate = await tx.client.updateMany({
          where: { id: payment.clientId, tenantId },
          data: { totalRevenue: { decrement: previousContribution } },
        });
        if (clientUpdate.count !== 1) throw new NotFoundError('Account not found', ErrorCodes.RESOURCE_NOT_FOUND);
      }
      await bookkeepingService.syncInvoicePayment(tenantId, id, tx);
      await domainEventOutbox.enqueue(tx, 'payment.voided', {
        tenantId,
        paymentId: id,
        invoiceId: payment.invoiceId!,
        invoiceNumber: (payment.invoice as any)?.invoiceNumber || '',
        clientId: payment.clientId,
        amount: toNumber(payment.amount),
        status: 'VOIDED',
        paidByUserId: actorUserId,
      }, { entityType: 'InvoicePayment', entityId: id, dedupeKey: `payment.voided:${id}` });
      return { payment, alreadyVoided: false };
    });

    const payment = transition.payment;
    if (transition.alreadyVoided) return this.getPayment(id, tenantId);
    activityLogger.log({
      tenantId,
      entityType: 'InvoicePayment',
      entityId: id,
      action: 'DELETE',
      module: 'payments',
      description: `Payment ${payment.paymentNumber || id} voided`,
      userId: actorUserId,
      metadata: { invoiceId: payment.invoiceId, amount: toNumber(payment.amount) },
    });
    return this.getPayment(id, tenantId);
  }

  async recordPayment(tenantId: string, data: Record<string, any>, actorUserId?: string, idempotencyKey?: string) {
    const invoiceId = data.invoiceId;
    if (!invoiceId) throw new BadRequestError('Payment must be linked to an invoice', ErrorCodes.VALIDATION_FAILED);
    const invoice = await prisma.invoice.findFirst({ where: { id: invoiceId, tenantId } });
    if (!invoice) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const amount = toNumber(data.amount);
    if (amount <= 0) throw new BadRequestError('Payment amount must be greater than zero', ErrorCodes.VALIDATION_FAILED);
    await bookkeepingService.setupIfEmpty(tenantId);
    let result: Record<string, any>;
    try {
      result = await invoicesRepository.recordPayment(
        invoiceId,
        tenantId,
        {
          amount,
          paymentMethod: String(data.paymentMethod || 'BANK_TRANSFER').toUpperCase() as any,
          paymentDate: data.paymentDate || undefined,
          reference: data.reference ?? null,
          notes: data.notes ?? null,
        },
        async (tx, payment) => {
          const clientUpdate = await tx.client.updateMany({
            where: { id: invoice.clientId, tenantId },
            data: { status: 'ACTIVE', totalRevenue: { increment: amount } },
          });
          if (clientUpdate.count !== 1) throw new NotFoundError('Account not found', ErrorCodes.RESOURCE_NOT_FOUND);

          const subscription = await tx.customerSubscription.findFirst({ where: { tenantId, invoiceId } });
          const currentInvoice = await tx.invoice.findFirst({
            where: { id: invoiceId, tenantId },
            select: { status: true },
          });
          if (subscription && currentInvoice?.status === 'PAID') {
            const subscriptionUpdate = await tx.customerSubscription.updateMany({
              where: { id: subscription.id, tenantId },
              data: { status: 'ACTIVE', activatedAt: subscription.activatedAt || new Date() },
            });
            if (subscriptionUpdate.count !== 1) throw new NotFoundError('Subscription not found', ErrorCodes.RESOURCE_NOT_FOUND);
          }

          await bookkeepingService.syncInvoicePayment(tenantId, payment.id, tx);
          await domainEventOutbox.enqueue(tx, 'payment.received', {
            tenantId,
            paymentId: payment.id,
            invoiceId,
            invoiceNumber: invoice.invoiceNumber,
            clientId: invoice.clientId,
            projectId: invoice.projectId || undefined,
            proposalId: invoice.quoteId || undefined,
            amount,
            status: currentInvoice?.status || 'PARTIALLY_PAID',
            paidByUserId: actorUserId,
          }, { entityType: 'InvoicePayment', entityId: payment.id, dedupeKey: `payment.received:${payment.id}` });
        },
        idempotencyKey,
      ) as any;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('Invoice not found')) throw new NotFoundError('Invoice not found', ErrorCodes.RESOURCE_NOT_FOUND);
      if (message.includes('Payment cannot exceed invoice balance')) {
        throw new BadRequestError('Payment cannot exceed invoice balance', ErrorCodes.VALIDATION_FAILED);
      }
      throw error;
    }

    const payment = result.recordedPayment;
    if (!payment) throw new BadRequestError('Payment could not be recorded', ErrorCodes.INVALID_INPUT);
    const { recordedPayment: _recordedPayment, paymentWasCreated, ...updatedInvoice } = result;
    const status = String(updatedInvoice.status || 'PARTIALLY_PAID');
    if (paymentWasCreated !== false) {
      activityLogger.log({ tenantId, entityType: 'InvoicePayment', entityId: payment.id, action: 'CREATE', module: 'billing', description: `Payment recorded for invoice ${invoice.invoiceNumber}`, userId: actorUserId, metadata: { invoiceId, amount, status } });
    }
    return { payment, invoice: updatedInvoice };
  }

  async createRenewalReminders(tenantId: string, days = 30, actorUserId?: string) {
    const now = new Date();
    const until = addDays(new Date(), days);
    const subscriptions = await prisma.customerSubscription.findMany({
      where: { tenantId, status: { notIn: ['CANCELLED', 'EXPIRED'] }, renewalDate: { gte: now, lte: until } },
      include: SUBSCRIPTION_INCLUDE,
    });
    const created = [];
    for (const subscription of subscriptions as any[]) {
      const existing = await prisma.task.findFirst({
        where: { tenantId, referenceDoctype: 'SubscriptionAutomation', referenceDocname: `renewal:${subscription.id}` },
      });
      if (existing) continue;
      const task = await prisma.task.create({
        data: {
          tenantId,
          title: `Renewal follow-up: ${subscription.client?.clientName || subscription.planName}`,
          description: `Subscription ${subscription.subscriptionNumber || subscription.id} renews on ${subscription.renewalDate.toISOString().slice(0, 10)}.`,
          status: 'TODO',
          priority: 'HIGH',
          dueDate: addDays(new Date(subscription.renewalDate), -7),
          assignedToId: subscription.ownerId || subscription.client?.assignedOwnerId || null,
          clientId: subscription.clientId,
          projectId: subscription.projectId || null,
          referenceDoctype: 'SubscriptionAutomation',
          referenceDocname: `renewal:${subscription.id}`,
        } as any,
      });
      created.push(task);
      activityLogger.log({ tenantId, entityType: 'Task', entityId: task.id, action: 'CREATE', module: 'billing', description: `Renewal task created for ${subscription.client?.clientName || subscription.planName}`, userId: actorUserId, metadata: { subscriptionId: subscription.id } });
    }
    return { checked: subscriptions.length, created: created.length, tasks: created };
  }

  async markPastDueSubscriptions(tenantId: string) {
    const overdueInvoices = await prisma.invoice.findMany({
      where: { tenantId, status: { in: ['SENT', 'OVERDUE'] as any }, dueDate: { lt: new Date() }, amountDue: { gt: 0 } as any },
      select: { id: true },
    });
    for (const invoice of overdueInvoices) {
      await prisma.invoice.update({ where: { id_tenantId: { id: invoice.id, tenantId } }, data: { status: 'OVERDUE' as any } });
      const subscription = await prisma.customerSubscription.findFirst({ where: { tenantId, invoiceId: invoice.id } });
      if (subscription && !['CANCELLED', 'EXPIRED'].includes(String(subscription.status))) {
        await prisma.customerSubscription.updateMany({ where: { id: subscription.id, tenantId }, data: { status: 'PAST_DUE' } });
        await this.ensureBillingFollowUpTask(tenantId, subscription as any);
      }
    }
  }

  private async ensureFirstInvoice(
    tenantId: string,
    subscription: Record<string, any>,
    actorUserId?: string,
    database: any = prismaAny,
    logActivity = true,
  ) {
    if (subscription.invoiceId) return subscription.invoiceId;
    const invoice = await this.createInvoice(tenantId, {
      subscriptionId: subscription.id,
      clientId: subscription.clientId,
      projectId: subscription.projectId,
      quoteId: subscription.quoteId,
      billingCycle: subscription.billingCycle,
      setupFee: subscription.setupFee,
      subscriptionAmount: normalizeCycle(subscription.billingCycle) === 'ANNUAL' ? subscription.arr : subscription.mrr,
      discountAmount: subscription.discountAmount,
      taxRate: subscription.taxRate,
      paymentTerms: subscription.paymentTerms,
      currency: 'CAD',
      status: 'DRAFT',
    }, actorUserId, database, logActivity);
    return invoice.id;
  }

  private async ensureOnboardingTask(
    tenantId: string,
    subscription: Record<string, any>,
    actorUserId?: string,
    database: any = prismaAny,
    logActivity = true,
  ) {
    const existing = await database.task.findFirst({ where: { tenantId, referenceDoctype: 'SubscriptionAutomation', referenceDocname: `onboarding:${subscription.id}` } });
    if (existing) return existing;
    return database.task.create({
      data: {
        tenantId,
        title: `Start onboarding: ${subscription.planName}`,
        description: 'Kick off Sales CRM onboarding, invite users, confirm seats, and schedule a setup call.',
        status: 'TODO',
        priority: 'HIGH',
        dueDate: addDays(new Date(), 1),
        assignedToId: subscription.ownerId || null,
        clientId: subscription.clientId,
        projectId: subscription.projectId || null,
        referenceDoctype: 'SubscriptionAutomation',
        referenceDocname: `onboarding:${subscription.id}`,
      } as any,
    }).then((task: Record<string, any>) => {
      if (logActivity) {
        activityLogger.log({ tenantId, entityType: 'Task', entityId: task.id, action: 'CREATE', module: 'billing', description: `Onboarding task created for subscription ${subscription.subscriptionNumber || subscription.id}`, userId: actorUserId });
      }
      return task;
    });
  }

  private async ensureBillingFollowUpTask(tenantId: string, subscription: Record<string, any>) {
    const existing = await prisma.task.findFirst({ where: { tenantId, referenceDoctype: 'SubscriptionAutomation', referenceDocname: `past-due:${subscription.id}` } });
    if (existing) return existing;
    return prisma.task.create({
      data: {
        tenantId,
        title: `Billing follow-up: ${subscription.planName}`,
        description: 'Subscription is past due. Follow up on payment and account status.',
        status: 'TODO',
        priority: 'URGENT',
        dueDate: new Date(),
        assignedToId: subscription.ownerId || null,
        clientId: subscription.clientId,
        projectId: subscription.projectId || null,
        referenceDoctype: 'SubscriptionAutomation',
        referenceDocname: `past-due:${subscription.id}`,
      } as any,
    });
  }
}

export const billingService = new BillingService();
