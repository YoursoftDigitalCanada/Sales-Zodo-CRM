// Billing plan changes wait for payment (NEW-017).
//
// Choosing a plan in Settings → Billing only records it as pending on the subscription.
// The workspace keeps its current plan, limits and modules. Only once payment for the
// pending plan is confirmed does activatePaidPlan() switch the plan and unlock its modules.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { getFullAccessDefinition, getPlanDefinition, isSignupPlan, type SignupPlan } from '../auth/signup-access';
import { BILLING_PLANS, normalizeBillingCycle, normalizePlanKey, type BillingCycle, type BillingPlanKey } from './settings.constants';

/** Which module set each billing plan unlocks. */
export const BILLING_PLAN_MODULE_TIER: Record<BillingPlanKey, SignupPlan> = {
  STARTER: 'basic',
  PROFESSIONAL: 'standard',
  ENTERPRISE: 'premium',
};

export function addBillingPeriod(billingCycle: BillingCycle, fromDate: Date = new Date()): Date {
  const next = new Date(fromDate);
  if (billingCycle === 'YEARLY') next.setFullYear(next.getFullYear() + 1);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

function asStringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? (value as string[]) : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Record<string, unknown>) } : {};
}

/**
 * The modules (or UI features) a workspace has after moving from one module tier to another:
 * keeps what it had turned on that the new tier still includes, adds what the new tier newly
 * offers, and drops what the new tier does not include. `null` (no explicit list, meaning
 * everything is on) stays `null`.
 */
export function nextEnabledList(current: string[] | null, previousAvailable: string[], nextAvailable: string[]): string[] | null {
  if (current === null) return null;
  const before = new Set(previousAvailable);
  const allowed = new Set(nextAvailable);
  const kept = current.filter((item) => allowed.has(item));
  const added = nextAvailable.filter((item) => !before.has(item));
  return Array.from(new Set([...kept, ...added]));
}

/** The tenant settings after the paid plan becomes active. */
export function settingsForActivatedPlan(settingsValue: unknown, planKey: BillingPlanKey): Record<string, unknown> {
  const settings = asRecord(settingsValue);
  const previousTier = typeof settings.plan === 'string' && isSignupPlan(settings.plan) ? settings.plan : null;
  const previous = previousTier ? getPlanDefinition(previousTier) : getFullAccessDefinition();
  const nextTier = BILLING_PLAN_MODULE_TIER[planKey];
  const next = getPlanDefinition(nextTier);

  const enabledModules = nextEnabledList(asStringArray(settings.enabledModules), previous.enabledModules, next.enabledModules);
  const uiFeatures = nextEnabledList(asStringArray(settings.uiFeatures), previous.uiFeatures, next.uiFeatures);

  return {
    ...settings,
    plan: nextTier,
    ...(enabledModules ? { enabledModules } : {}),
    ...(uiFeatures ? { uiFeatures } : {}),
  };
}

export interface ConfirmPlanPaymentInput {
  amount: number;
  reference?: string | null;
}

export interface ActivatedPlan {
  planType: BillingPlanKey;
  billingCycle: BillingCycle;
  amount: number;
  reference: string | null;
  enabledModules: string[] | null;
}

/**
 * Payment for the workspace's pending plan is confirmed: make that plan active, record the
 * payment and unlock the plan's modules, all in one transaction.
 */
export async function activatePaidPlan(tenantId: string, input: ConfirmPlanPaymentInput): Promise<ActivatedPlan> {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new BadRequestError('Enter the amount that was paid for the plan.');
  }

  const [tenant, subscription] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true, settings: true } }),
    prisma.subscription.findUnique({ where: { tenantId } }),
  ]);
  if (!tenant) throw new NotFoundError('Workspace not found');
  if (!subscription?.pendingPlanType) {
    throw new BadRequestError('This workspace has no plan change waiting for payment.');
  }

  const planType = normalizePlanKey(subscription.pendingPlanType);
  const billingCycle = normalizeBillingCycle(subscription.pendingBillingCycle);
  const plan = BILLING_PLANS[planType];
  const now = new Date();
  const settings = settingsForActivatedPlan(tenant.settings, planType);

  await prisma.$transaction([
    prisma.subscription.update({
      where: { tenantId },
      data: {
        planType,
        billingCycle,
        monthlyRate: plan.monthlyPrice,
        status: 'ACTIVE',
        cancelledAt: null,
        nextBillingDate: addBillingPeriod(billingCycle, now),
        totalPaid: { increment: new Prisma.Decimal(amount.toFixed(2)) },
        failedPayments: 0,
        pendingPlanType: null,
        pendingBillingCycle: null,
        pendingRequestedAt: null,
      },
    }),
    prisma.tenant.update({
      where: { id: tenantId },
      data: {
        subscriptionTier: planType.toLowerCase(),
        settings: settings as Prisma.InputJsonValue,
      },
    }),
  ]);

  return {
    planType,
    billingCycle,
    amount,
    reference: input.reference?.trim() || null,
    enabledModules: asStringArray(settings.enabledModules),
  };
}
