// NEW-017: choosing a billing plan must not unlock its modules. The plan waits as pending
// until payment for it is confirmed; only then does it become active.

type Row = Record<string, any>;

const db: { subscription: Row | null; tenant: Row } = {
  subscription: null,
  tenant: { id: 't1', subscriptionTier: 'standard', settings: {} },
};

const applyData = (target: Row, data: Row) => {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && 'increment' in value) {
      target[key] = Number(target[key] || 0) + Number((value as any).increment);
    } else {
      target[key] = value;
    }
  }
};

const prismaMock = {
  subscription: {
    findUnique: jest.fn(async () => (db.subscription ? { ...db.subscription } : null)),
    update: jest.fn(async ({ data }: any) => {
      applyData(db.subscription!, data);
      return db.subscription;
    }),
    create: jest.fn(async ({ data }: any) => {
      db.subscription = { id: 's1', totalPaid: 0, billingCycle: 'MONTHLY', ...data };
      return db.subscription;
    }),
  },
  tenant: {
    findUnique: jest.fn(async () => ({ ...db.tenant })),
    update: jest.fn(async ({ data }: any) => {
      applyData(db.tenant, data);
      return db.tenant;
    }),
  },
  $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
};

jest.mock('../../src/config/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/modules/settings/settings.manager', () => ({
  settingsManager: {
    getBillingContext: jest.fn(async () => ({
      tenant: { fileStorageQuota: 0, fileStorageUsed: 0 },
      subscription: db.subscription,
      usersCount: 1,
      contactsCount: 0,
      apiCallsCount: 0,
    })),
  },
}));

import { settingsService } from '../../src/modules/settings/settings.service';
import { activatePaidPlan, nextEnabledList, settingsForActivatedPlan } from '../../src/modules/settings/plan-activation';
import { getPlanDefinition } from '../../src/modules/auth/signup-access';

const standardModules = getPlanDefinition('standard').enabledModules;
const premiumModules = getPlanDefinition('premium').enabledModules;

describe('billing plan becomes active only after payment (NEW-017)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.subscription = {
      id: 's1',
      tenantId: 't1',
      planType: 'PROFESSIONAL',
      billingCycle: 'MONTHLY',
      status: 'ACTIVE',
      monthlyRate: 249,
      totalPaid: 249,
      failedPayments: 0,
      pendingPlanType: null,
      pendingBillingCycle: null,
      pendingRequestedAt: null,
    };
    db.tenant = {
      id: 't1',
      subscriptionTier: 'professional',
      settings: { plan: 'standard', enabledModules: [...standardModules], uiFeatures: [] },
    };
  });

  it('choosing Enterprise records it as pending and keeps the current plan and modules', async () => {
    const billing = await settingsService.updateBilling('t1', { planType: 'ENTERPRISE', billingCycle: 'YEARLY' });

    expect(db.subscription!.planType).toBe('PROFESSIONAL');
    expect(db.subscription!.status).toBe('ACTIVE');
    expect(db.subscription!.pendingPlanType).toBe('ENTERPRISE');
    expect(db.subscription!.pendingBillingCycle).toBe('YEARLY');
    expect(prismaMock.tenant.update).not.toHaveBeenCalled();
    expect(db.tenant.settings.enabledModules).toEqual(standardModules);
    expect(db.tenant.subscriptionTier).toBe('professional');

    expect(billing.key).toBe('PROFESSIONAL');
    expect(billing.pendingChange).toMatchObject({ planType: 'ENTERPRISE', name: 'Enterprise', billingCycle: 'YEARLY', rate: 4309 });
  });

  it('choosing the plan that is already active clears a pending request', async () => {
    db.subscription!.pendingPlanType = 'ENTERPRISE';
    db.subscription!.pendingBillingCycle = 'MONTHLY';
    const billing = await settingsService.updateBilling('t1', { planType: 'PROFESSIONAL', billingCycle: 'MONTHLY' });
    expect(db.subscription!.pendingPlanType).toBeNull();
    expect(billing.pendingChange).toBeNull();
  });

  it('a workspace without a subscription gets a row that mirrors its tier, with the plan pending', async () => {
    db.subscription = null;
    db.tenant.subscriptionTier = 'standard';
    await settingsService.updateBilling('t1', { planType: 'ENTERPRISE', billingCycle: 'MONTHLY' });
    expect(db.subscription).toMatchObject({ planType: 'standard', status: 'TRIAL', pendingPlanType: 'ENTERPRISE' });
    expect(prismaMock.tenant.update).not.toHaveBeenCalled();
  });

  it('the pending request can be withdrawn, and withdrawing with none pending is refused', async () => {
    db.subscription!.pendingPlanType = 'ENTERPRISE';
    const billing = await settingsService.cancelPendingBillingChange('t1');
    expect(billing.pendingChange).toBeNull();
    await expect(settingsService.cancelPendingBillingChange('t1')).rejects.toThrow('no plan change waiting');
  });

  it('confirming payment activates the pending plan, records the payment and unlocks its modules', async () => {
    await settingsService.updateBilling('t1', { planType: 'ENTERPRISE', billingCycle: 'MONTHLY' });
    const result = await activatePaidPlan('t1', { amount: 399, reference: ' INV-77 ' });

    expect(result).toMatchObject({ planType: 'ENTERPRISE', billingCycle: 'MONTHLY', amount: 399, reference: 'INV-77' });
    expect(db.subscription).toMatchObject({
      planType: 'ENTERPRISE',
      status: 'ACTIVE',
      monthlyRate: 399,
      totalPaid: 648,
      pendingPlanType: null,
      pendingBillingCycle: null,
    });
    expect(db.tenant.subscriptionTier).toBe('enterprise');
    expect(db.tenant.settings.plan).toBe('premium');
    for (const slug of premiumModules) expect(db.tenant.settings.enabledModules).toContain(slug);
  });

  it('refuses to confirm when nothing is pending or the amount is not positive', async () => {
    await expect(activatePaidPlan('t1', { amount: 399 })).rejects.toThrow('no plan change waiting for payment');
    db.subscription!.pendingPlanType = 'ENTERPRISE';
    await expect(activatePaidPlan('t1', { amount: 0 })).rejects.toThrow('amount');
    expect(db.subscription!.planType).toBe('PROFESSIONAL');
  });
});

describe('module list when a paid plan activates', () => {
  it('keeps modules the workspace turned off, adds newly offered ones, drops ones the plan lacks', () => {
    expect(nextEnabledList(['a', 'b'], ['a', 'b', 'c'], ['a', 'c', 'd'])).toEqual(['a', 'd']);
    expect(nextEnabledList(null, ['a'], ['a', 'b'])).toBeNull();
  });

  it('keeps other settings and leaves "everything on" workspaces without an explicit list', () => {
    const next = settingsForActivatedPlan({ currency: 'CAD' }, 'STARTER');
    expect(next).toEqual({ currency: 'CAD', plan: 'basic' });
  });
});
