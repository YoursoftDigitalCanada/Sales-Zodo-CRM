jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { FINANCE_MODULE_SLUGS } from '../../src/modules/auth/signup-access';
import { resolveTenantOnboardingAccess } from '../../src/modules/tenants/tenant-onboarding.config';
import { requireTenantModules } from '../../src/common/middleware/module.middleware';
import { requirePermission } from '../../src/common/middleware/permission.middleware';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const repair = require('../../scripts/finance-entitlement-repair.js');
const TENANT_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_TENANT_ID = '22222222-2222-4222-8222-222222222222';

const tenant = (overrides: Record<string, unknown> = {}) => ({
  id: TENANT_ID,
  status: 'ACTIVE',
  subscriptionTier: 'standard',
  settings: {
    enabledModules: ['leads', 'finance'],
    modules: ['leads', 'finance'],
    uiFeatures: ['leads', 'finance'],
    privateSmtpPassword: 'must-never-appear-in-audit',
  },
  ...overrides,
});

const manifestFor = (row = tenant(), decisions: Record<string, string> = {}) => ({
  version: 1,
  tenantId: row.id,
  expectedSettingsHash: repair.inventory(row).settingsHash,
  expectedTenantStatus: row.status,
  expectedSubscriptionTier: row.subscriptionTier,
  reviewedBy: 'finance-admin',
  approvalRef: 'ACCESS-123',
  rationale: 'Confirmed enabled products against the tenant agreement.',
  decisions: {
    invoices: 'enable',
    payments: 'enable',
    subscriptions: 'keep_disabled',
    'pricing-plans': 'keep_disabled',
    bookkeeping: 'keep_disabled',
    ...decisions,
  },
});

const dbFor = (row = tenant()) => {
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ id: row.id }]),
    auditLog: { create: jest.fn().mockResolvedValue({ id: 'audit-id' }) },
    tenant: {
      findUnique: jest.fn().mockResolvedValue(row),
      update: jest.fn().mockResolvedValue(row),
    },
  };
  const prisma = { $transaction: jest.fn((action: (client: typeof tx) => unknown) => action(tx)) };
  return { tx, prisma };
};

describe('existing-tenant finance entitlement repair', () => {
  it('matches the current finance child-module definitions', () => {
    expect(repair.CHILD_MODULES).toEqual(FINANCE_MODULE_SLUGS.filter((slug) => slug !== 'finance'));
  });

  it('inventories one old tenant without exposing unrelated settings or secrets', () => {
    const output = repair.inventory(tenant());
    expect(output).toMatchObject({
      tenantId: TENANT_ID,
      classification: 'OLD_FINANCE_ONLY',
      presentChildren: [],
      reviewRequired: true,
    });
    expect(output.missingChildren).toEqual(repair.CHILD_MODULES);
    expect(JSON.stringify(output)).not.toContain('must-never-appear-in-audit');
    expect(output.settingsHash).toMatch(/^[a-f0-9]{64}$/);
    expect(repair.parseArgs(['inventory', `--tenant-id=${TENANT_ID}`, '--execute'])).toMatchObject({ execute: true });
    expect(() => repair.parseArgs(['inventory'])).toThrow('single UUID');
  });

  it('requires a complete, tenant-matched review manifest and never infers grants', () => {
    const row = tenant();
    expect(() => repair.planApply(row, { ...manifestFor(row), decisions: { invoices: 'enable' } })).toThrow('complete reviewed manifest');
    expect(() => repair.planApply(row, { ...manifestFor(row), tenantId: OTHER_TENANT_ID })).toThrow('complete reviewed manifest');
    expect(() => repair.planApply(row, manifestFor(row, { invoices: 'keep_disabled', payments: 'keep_disabled' })))
      .toThrow('No finance child module');
  });

  it('blocks finance-disabled or partially migrated tenants and explicitly disabled children', () => {
    const noFinance = tenant({ settings: { enabledModules: ['leads'] } });
    expect(repair.inventory(noFinance).classification).toBe('FINANCE_NOT_ENABLED');
    expect(() => repair.planApply(noFinance, manifestFor(noFinance))).toThrow('not finance-only');

    const partial = tenant({ settings: { enabledModules: ['finance', 'invoices'] } });
    expect(repair.inventory(partial).classification).toBe('PARTIAL_GRANULAR_FINANCE');
    expect(() => repair.planApply(partial, manifestFor(partial))).toThrow('not finance-only');

    const conflict = tenant({ settings: { enabledModules: ['finance'], modules: ['leads'] } });
    expect(repair.inventory(conflict).conflictingSignals).toContain('finance_group_not_selected');
    expect(() => repair.planApply(conflict, manifestFor(conflict))).toThrow('intent is conflicting');

    const disabled = tenant({ settings: { enabledModules: ['finance'], disabledModules: ['payments'] } });
    expect(() => repair.planApply(disabled, manifestFor(disabled))).toThrow('explicitly disabled');
  });

  it('honors plan availability and conflicting onboarding selections', () => {
    const unavailable = tenant({ settings: {
      enabledModules: ['finance'],
      availableModules: ['finance', 'invoices'],
    } });
    expect(repair.inventory(unavailable).unavailableChildren).toContain('payments');
    expect(() => repair.planApply(unavailable, manifestFor(unavailable))).toThrow('outside the tenant available modules');

    const reviewed = manifestFor(unavailable, { payments: 'keep_disabled' });
    expect(repair.planApply(unavailable, reviewed).receipt.grantedModules).toEqual(['invoices']);

    const onboardingMismatch = tenant({ settings: {
      enabledModules: ['finance'],
      onboarding: { modules: ['leads'] },
    } });
    expect(repair.inventory(onboardingMismatch).conflictingSignals).toContain('finance_onboarding_group_not_selected');
    expect(() => repair.planApply(onboardingMismatch, manifestFor(onboardingMismatch))).toThrow('intent is conflicting');

    const unavailableFinance = tenant({ settings: {
      enabledModules: ['finance'], availableModules: ['leads'],
    } });
    expect(repair.inventory(unavailableFinance).conflictingSignals).toContain('finance_unavailable_under_plan');
    expect(() => repair.planApply(unavailableFinance, manifestFor(unavailableFinance))).toThrow('intent is conflicting');
  });

  it('refuses a stale review after settings, status, or tier changes', () => {
    const row = tenant();
    const manifest = manifestFor(row);
    expect(() => repair.planApply(tenant({ settings: { enabledModules: ['finance'] } }), manifest)).toThrow('settings changed');
    expect(() => repair.planApply(tenant({ subscriptionTier: 'premium' }), manifest)).toThrow('tier changed');
    expect(() => repair.planApply(tenant({ status: 'SUSPENDED' }), manifest)).toThrow('active or trial');
  });

  it('applies only approved modules under a tenant row lock and records a secret-free receipt', async () => {
    const row = tenant();
    const { prisma, tx } = dbFor(row);
    const persistReceipt = jest.fn();
    const receipt = await repair.applyTenant(prisma, TENANT_ID, manifestFor(row), persistReceipt);

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.tenant.findUnique).toHaveBeenCalledWith({ where: { id: TENANT_ID }, select: expect.any(Object) });
    expect(tx.tenant.update).toHaveBeenCalledWith({
      where: { id: TENANT_ID },
      data: { settings: { ...row.settings, enabledModules: ['leads', 'finance', 'invoices', 'payments'] } },
    });
    expect(persistReceipt).toHaveBeenCalledWith(receipt);
    expect(persistReceipt.mock.invocationCallOrder[0]).toBeLessThan(tx.tenant.update.mock.invocationCallOrder[0]);
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: TENANT_ID,
      action: 'PERMISSION_CHANGE',
      entityType: 'Tenant',
      entityId: TENANT_ID,
      oldValues: { settingsHash: receipt.previousSettingsHash },
      newValues: expect.objectContaining({ grantedModules: ['invoices', 'payments'] }),
    }) });
    expect(tx.auditLog.create.mock.invocationCallOrder[0]).toBeGreaterThan(tx.tenant.update.mock.invocationCallOrder[0]);
    expect(receipt.grantedModules).toEqual(['invoices', 'payments']);
    expect(JSON.stringify(receipt)).not.toContain('must-never-appear-in-audit');
  });

  it('does not write on a wrong-tenant lookup or stale in-transaction snapshot', async () => {
    const row = tenant();
    const { prisma, tx } = dbFor(row);
    const writer = jest.fn();
    await expect(repair.applyTenant(prisma, OTHER_TENANT_ID, manifestFor(row), writer)).rejects.toMatchObject({ code: 'TENANT_NOT_FOUND' });
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();

    tx.tenant.findUnique.mockResolvedValueOnce(tenant({ settings: { enabledModules: ['finance'] } }));
    await expect(repair.applyTenant(prisma, TENANT_ID, manifestFor(row), writer)).rejects.toMatchObject({ code: 'STALE_REVIEW' });
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
    expect(writer).not.toHaveBeenCalled();
  });

  it('rolls back only this repair, blocks later edits, and rejects forged receipts', async () => {
    const row = tenant();
    const { nextSettings, receipt } = repair.planApply(row, manifestFor(row));
    const applied = tenant({ settings: nextSettings });
    const plan = repair.planRollback(applied, receipt);
    expect(plan.nextSettings).toEqual(row.settings);
    expect(plan.audit.removedModules).toEqual(['invoices', 'payments']);
    expect(JSON.stringify(plan.audit)).not.toContain('must-never-appear-in-audit');

    const { prisma, tx } = dbFor(applied);
    const auditWriter = jest.fn();
    await repair.rollbackTenant(prisma, TENANT_ID, receipt, auditWriter);
    expect(tx.tenant.update).toHaveBeenCalledWith({ where: { id: TENANT_ID }, data: { settings: row.settings } });
    expect(tx.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: TENANT_ID,
      action: 'PERMISSION_CHANGE',
      description: 'Reviewed finance child-module entitlement rollback',
      newValues: expect.objectContaining({ removedModules: ['invoices', 'payments'] }),
    }) });
    expect(auditWriter).toHaveBeenCalledTimes(1);

    const laterEdit = tenant({ settings: { ...nextSettings, otherChange: true } });
    expect(() => repair.planRollback(laterEdit, receipt)).toThrow('settings changed');
    expect(() => repair.planRollback(tenant({ settings: nextSettings, status: 'SUSPENDED' }), receipt))
      .toThrow('status or subscription tier changed');
    expect(() => repair.planRollback(tenant({ settings: nextSettings, subscriptionTier: 'premium' }), receipt))
      .toThrow('status or subscription tier changed');
    expect(() => repair.planRollback(applied, { ...receipt, tenantId: OTHER_TENANT_ID })).toThrow('valid apply receipt');
    expect(() => repair.planRollback(applied, { ...receipt, grantedModules: ['invoices'] })).toThrow('reconstruct');
  });

  it('does not update if durable audit persistence fails', async () => {
    const row = tenant();
    const { prisma, tx } = dbFor(row);
    await expect(repair.applyTenant(prisma, TENANT_ID, manifestFor(row), () => { throw new Error('disk full'); }))
      .rejects.toThrow('disk full');
    expect(tx.tenant.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
});

describe('finance module and permission gates across old and new tenants', () => {
  const checkModule = (enabledModules: string[], permissionCode: string) => {
    const req = {
      tenant: { id: TENANT_ID, settings: { enabledModules } },
      context: { tenantId: TENANT_ID },
      permissions: permissionCode ? [permissionCode] : [],
    } as any;
    const moduleNext = jest.fn();
    requireTenantModules('payments')(req, {} as any, moduleNext);
    return { req, moduleNext };
  };

  it('keeps old finance-only tenants blocked even with payment permission', () => {
    const { moduleNext } = checkModule(['finance'], PERMISSIONS.PAYMENTS_VIEW);
    expect(moduleNext.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: 'MODULE_DISABLED' });
  });

  it('allows a reviewed child grant but still requires the payment permission', async () => {
    const row = tenant();
    const { nextSettings } = repair.planApply(row, manifestFor(row));
    const { req, moduleNext } = checkModule(nextSettings.enabledModules, '');
    expect(moduleNext).toHaveBeenCalledWith();
    const permissionNext = jest.fn();
    await requirePermission(PERMISSIONS.PAYMENTS_VIEW)(req, {} as any, permissionNext);
    expect(permissionNext.mock.calls[0][0]).toMatchObject({ statusCode: 403, code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
    req.permissions = [PERMISSIONS.PAYMENTS_VIEW];
    const allowed = jest.fn();
    await requirePermission(PERMISSIONS.PAYMENTS_VIEW)(req, {} as any, allowed);
    expect(allowed).toHaveBeenCalledWith();
  });

  it('gives newly onboarded finance tenants granular gates and leaves finance-disabled tenants blocked', () => {
    const enabled = resolveTenantOnboardingAccess('standard', ['finance']).enabledModules;
    expect(checkModule(enabled, PERMISSIONS.PAYMENTS_VIEW).moduleNext).toHaveBeenCalledWith();
    const disabled = resolveTenantOnboardingAccess('standard', ['leads']).enabledModules;
    expect(checkModule(disabled, PERMISSIONS.PAYMENTS_VIEW).moduleNext.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });
});
