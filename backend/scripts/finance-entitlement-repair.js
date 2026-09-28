#!/usr/bin/env node

// Operator-run repair for tenants created before finance child-module gates.
// No database connection is opened when this file is imported by tests.
const crypto = require('node:crypto');
const fs = require('node:fs');

const CHILD_MODULES = Object.freeze([
  'invoices',
  'payments',
  'subscriptions',
  'pricing-plans',
  'bookkeeping',
]);
const TENANT_SELECT = {
  id: true,
  status: true,
  subscriptionTier: true,
  settings: true,
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class RepairError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RepairError';
    this.code = code;
  }
}

function fail(code, message) {
  throw new RepairError(code, message);
}

function sortedJson(value) {
  if (Array.isArray(value)) return value.map(sortedJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortedJson(value[key])]));
  }
  return value;
}

function settingsHash(settings) {
  return crypto.createHash('sha256').update(JSON.stringify(sortedJson(settings))).digest('hex');
}

function validateTenantId(tenantId) {
  if (typeof tenantId !== 'string' || !UUID.test(tenantId)) {
    fail('INVALID_TENANT_ID', 'A single UUID --tenant-id is required.');
  }
}

function validateModules(value, field) {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || !entry.trim())
    || new Set(value).size !== value.length) {
    fail('INVALID_TENANT_SETTINGS', `${field} must be an array of unique module names.`);
  }
  return value;
}

function readSettings(tenant) {
  if (!tenant || !tenant.settings || typeof tenant.settings !== 'object' || Array.isArray(tenant.settings)) {
    fail('INVALID_TENANT_SETTINGS', 'Tenant settings must be a JSON object.');
  }
  const settings = tenant.settings;
  validateModules(settings.enabledModules, 'enabledModules');
  for (const field of ['modules', 'uiFeatures', 'disabledModules', 'availableModules']) {
    if (settings[field] !== undefined) validateModules(settings[field], field);
  }
  if (settings.onboarding !== undefined) {
    if (!settings.onboarding || typeof settings.onboarding !== 'object' || Array.isArray(settings.onboarding)) {
      fail('INVALID_TENANT_SETTINGS', 'onboarding must be a JSON object.');
    }
    if (settings.onboarding.modules !== undefined) {
      validateModules(settings.onboarding.modules, 'onboarding.modules');
    }
  }
  return settings;
}

function inventory(tenant) {
  const settings = readSettings(tenant);
  const enabled = settings.enabledModules;
  const presentChildren = CHILD_MODULES.filter((slug) => enabled.includes(slug));
  const conflictingSignals = [];
  if (settings.modules && !settings.modules.includes('finance')) conflictingSignals.push('finance_group_not_selected');
  if (settings.onboarding?.modules && !settings.onboarding.modules.includes('finance')) {
    conflictingSignals.push('finance_onboarding_group_not_selected');
  }
  if (settings.uiFeatures && !settings.uiFeatures.includes('finance')) conflictingSignals.push('finance_ui_feature_not_selected');
  if (settings.disabledModules && settings.disabledModules.includes('finance')) conflictingSignals.push('finance_explicitly_disabled');
  if (settings.availableModules && !settings.availableModules.includes('finance')) {
    conflictingSignals.push('finance_unavailable_under_plan');
  }
  const classification = !enabled.includes('finance') ? 'FINANCE_NOT_ENABLED'
    : presentChildren.length === 0 ? 'OLD_FINANCE_ONLY'
      : presentChildren.length === CHILD_MODULES.length ? 'GRANULAR_FINANCE' : 'PARTIAL_GRANULAR_FINANCE';
  return {
    tenantId: tenant.id,
    tenantStatus: tenant.status,
    subscriptionTier: tenant.subscriptionTier,
    classification,
    financeEnabled: enabled.includes('finance'),
    presentChildren,
    missingChildren: CHILD_MODULES.filter((slug) => !presentChildren.includes(slug)),
    unavailableChildren: settings.availableModules
      ? CHILD_MODULES.filter((slug) => !settings.availableModules.includes(slug)) : [],
    explicitlyDisabledChildren: settings.disabledModules
      ? CHILD_MODULES.filter((slug) => settings.disabledModules.includes(slug)) : [],
    conflictingSignals,
    settingsHash: settingsHash(settings),
    reviewRequired: classification === 'OLD_FINANCE_ONLY',
  };
}

function validateManifest(manifest, tenantId) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || manifest.version !== 1 || manifest.tenantId !== tenantId
    || !/^[a-f0-9]{64}$/.test(manifest.expectedSettingsHash || '')
    || typeof manifest.expectedTenantStatus !== 'string'
    || typeof manifest.expectedSubscriptionTier !== 'string'
    || typeof manifest.reviewedBy !== 'string' || !manifest.reviewedBy.trim()
    || typeof manifest.approvalRef !== 'string' || !manifest.approvalRef.trim()
    || typeof manifest.rationale !== 'string' || !manifest.rationale.trim()
    || !manifest.decisions || typeof manifest.decisions !== 'object' || Array.isArray(manifest.decisions)
    || Object.keys(manifest.decisions).length !== CHILD_MODULES.length
    || CHILD_MODULES.some((slug) => !['enable', 'keep_disabled'].includes(manifest.decisions[slug]))) {
    fail('REVIEW_MANIFEST_REQUIRED', 'A complete reviewed manifest for this tenant and all finance child modules is required.');
  }
  return manifest;
}

function planApply(tenant, manifest) {
  const snapshot = inventory(tenant);
  validateManifest(manifest, tenant.id);
  if (snapshot.classification !== 'OLD_FINANCE_ONLY' || snapshot.conflictingSignals.length) {
    fail('NOT_REPAIR_CANDIDATE', 'Finance entitlement intent is conflicting or this tenant is not finance-only; manual review is required.');
  }
  if (!['ACTIVE', 'TRIAL'].includes(tenant.status)) {
    fail('INACTIVE_TENANT', 'Only active or trial tenants can receive entitlement changes.');
  }
  if (manifest.expectedSettingsHash !== snapshot.settingsHash) {
    fail('STALE_REVIEW', 'Tenant settings changed since inventory; review again before applying.');
  }
  if (manifest.expectedTenantStatus !== tenant.status || manifest.expectedSubscriptionTier !== tenant.subscriptionTier) {
    fail('STALE_REVIEW', 'Tenant status or subscription tier changed since inventory; review again before applying.');
  }
  const settings = readSettings(tenant);
  const grantedModules = CHILD_MODULES.filter((slug) => manifest.decisions[slug] === 'enable');
  if (!grantedModules.length) fail('NO_GRANTS_APPROVED', 'No finance child module was approved for enablement.');
  if (grantedModules.some((slug) => settings.disabledModules?.includes(slug))) {
    fail('EXPLICITLY_DISABLED', 'A reviewed grant conflicts with an explicitly disabled module.');
  }
  if (grantedModules.some((slug) => settings.availableModules && !settings.availableModules.includes(slug))) {
    fail('NOT_AVAILABLE_UNDER_PLAN', 'A reviewed grant is outside the tenant available modules.');
  }
  const nextSettings = { ...settings, enabledModules: [...settings.enabledModules, ...grantedModules] };
  const receipt = {
    kind: 'finance-entitlement-apply-receipt',
    version: 1,
    tenantId: tenant.id,
    previousSettingsHash: snapshot.settingsHash,
    resultSettingsHash: settingsHash(nextSettings),
    grantedModules,
    appliedTenantStatus: tenant.status,
    appliedSubscriptionTier: tenant.subscriptionTier,
    reviewedBy: manifest.reviewedBy.trim(),
    approvalRef: manifest.approvalRef.trim(),
    createdAt: new Date().toISOString(),
  };
  return { nextSettings, receipt };
}

function planRollback(tenant, receipt) {
  const settings = readSettings(tenant);
  if (!receipt || receipt.kind !== 'finance-entitlement-apply-receipt' || receipt.version !== 1
    || receipt.tenantId !== tenant.id || !/^[a-f0-9]{64}$/.test(receipt.previousSettingsHash || '')
    || !/^[a-f0-9]{64}$/.test(receipt.resultSettingsHash || '')
    || typeof receipt.appliedTenantStatus !== 'string'
    || typeof receipt.appliedSubscriptionTier !== 'string'
    || !Array.isArray(receipt.grantedModules) || !receipt.grantedModules.length
    || new Set(receipt.grantedModules).size !== receipt.grantedModules.length
    || receipt.grantedModules.some((slug) => !CHILD_MODULES.includes(slug))) {
    fail('INVALID_RECEIPT', 'A valid apply receipt for this tenant is required.');
  }
  if (tenant.status !== receipt.appliedTenantStatus || tenant.subscriptionTier !== receipt.appliedSubscriptionTier) {
    fail('STALE_ROLLBACK', 'Tenant status or subscription tier changed since apply; automatic rollback is unsafe.');
  }
  if (settingsHash(settings) !== receipt.resultSettingsHash) {
    fail('STALE_ROLLBACK', 'Tenant settings changed since apply; automatic rollback is unsafe.');
  }
  if (receipt.grantedModules.some((slug) => !settings.enabledModules.includes(slug))) {
    fail('STALE_ROLLBACK', 'A granted module is no longer present; automatic rollback is unsafe.');
  }
  const nextSettings = {
    ...settings,
    enabledModules: settings.enabledModules.filter((slug) => !receipt.grantedModules.includes(slug)),
  };
  if (settingsHash(nextSettings) !== receipt.previousSettingsHash) {
    fail('INVALID_RECEIPT', 'Receipt does not reconstruct the previous settings; rollback is blocked.');
  }
  return {
    nextSettings,
    audit: {
      kind: 'finance-entitlement-rollback-audit',
      version: 1,
      tenantId: tenant.id,
      previousSettingsHash: receipt.resultSettingsHash,
      resultSettingsHash: receipt.previousSettingsHash,
      removedModules: receipt.grantedModules,
      approvalRef: receipt.approvalRef,
      createdAt: new Date().toISOString(),
    },
  };
}

async function loadTenant(prisma, tenantId) {
  validateTenantId(tenantId);
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: TENANT_SELECT });
  if (!tenant || tenant.id !== tenantId) fail('TENANT_NOT_FOUND', 'Tenant not found.');
  return tenant;
}

async function withLockedTenant(prisma, tenantId, operation) {
  validateTenantId(tenantId);
  return prisma.$transaction(async (tx) => {
    // Lock the tenant row so the hash check and JSON update are one operation.
    const rows = await tx.$queryRaw`SELECT "id" FROM "Tenant" WHERE "id" = ${tenantId} FOR UPDATE`;
    if (!rows.length || rows[0].id !== tenantId) fail('TENANT_NOT_FOUND', 'Tenant not found.');
    const tenant = await loadTenant(tx, tenantId);
    return operation(tx, tenant);
  });
}

async function applyTenant(prisma, tenantId, manifest, persistReceipt) {
  if (typeof persistReceipt !== 'function') fail('AUDIT_PATH_REQUIRED', 'A durable apply receipt writer is required.');
  return withLockedTenant(prisma, tenantId, async (tx, tenant) => {
    const { nextSettings, receipt } = planApply(tenant, manifest);
    await persistReceipt(receipt);
    await tx.tenant.update({ where: { id: tenantId }, data: { settings: nextSettings } });
    await tx.auditLog.create({
      data: {
        tenantId,
        action: 'PERMISSION_CHANGE',
        module: 'tenants',
        description: 'Reviewed finance child-module entitlement repair',
        entityType: 'Tenant',
        entityId: tenantId,
        oldValues: { settingsHash: receipt.previousSettingsHash },
        newValues: {
          settingsHash: receipt.resultSettingsHash,
          grantedModules: receipt.grantedModules,
          reviewedBy: receipt.reviewedBy,
          approvalRef: receipt.approvalRef,
        },
      },
    });
    return receipt;
  });
}

async function rollbackTenant(prisma, tenantId, receipt, persistAudit) {
  if (typeof persistAudit !== 'function') fail('AUDIT_PATH_REQUIRED', 'A durable rollback audit writer is required.');
  return withLockedTenant(prisma, tenantId, async (tx, tenant) => {
    const { nextSettings, audit } = planRollback(tenant, receipt);
    await persistAudit(audit);
    await tx.tenant.update({ where: { id: tenantId }, data: { settings: nextSettings } });
    await tx.auditLog.create({
      data: {
        tenantId,
        action: 'PERMISSION_CHANGE',
        module: 'tenants',
        description: 'Reviewed finance child-module entitlement rollback',
        entityType: 'Tenant',
        entityId: tenantId,
        oldValues: { settingsHash: audit.previousSettingsHash },
        newValues: {
          settingsHash: audit.resultSettingsHash,
          removedModules: audit.removedModules,
          approvalRef: audit.approvalRef,
        },
      },
    });
    return audit;
  });
}

function parseArgs(argv) {
  const [command, ...raw] = argv;
  if (!['inventory', 'apply', 'rollback'].includes(command)) {
    fail('INVALID_COMMAND', 'Use inventory, apply, or rollback.');
  }
  const options = {};
  for (const arg of raw) {
    const match = /^--(tenant-id|manifest|receipt|audit-file)=(.+)$/.exec(arg);
    if (arg === '--execute') {
      if (options.execute) fail('INVALID_ARGUMENT', 'Duplicate --execute.');
      options.execute = true;
    } else if (match && !options[match[1]]) {
      options[match[1]] = match[2];
    } else {
      fail('INVALID_ARGUMENT', 'Unknown or duplicate argument.');
    }
  }
  validateTenantId(options['tenant-id']);
  return { command, ...options };
}

function writeAuditExclusive(filePath, value) {
  const fd = fs.openSync(filePath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

async function runCli(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  if (options.command === 'inventory' && (options.execute || options.manifest || options.receipt || options['audit-file'])) {
    fail('INVALID_ARGUMENT', 'Inventory is read-only and accepts only --tenant-id.');
  }
  if (options.command === 'apply' && (!options.manifest || options['audit-file'] || (options.execute && !options.receipt))) {
    fail('INVALID_ARGUMENT', 'Apply needs --manifest and --receipt when --execute is used.');
  }
  if (options.command === 'rollback' && (!options.receipt || options.manifest || (options.execute && !options['audit-file']))) {
    fail('INVALID_ARGUMENT', 'Rollback needs --receipt and --audit-file when --execute is used.');
  }
  if (!process.env.DATABASE_URL) fail('DATABASE_URL_REQUIRED', 'DATABASE_URL must be supplied explicitly.');
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient();
  try {
    const tenantId = options['tenant-id'];
    if (options.command === 'inventory') {
      return { dryRun: true, ...inventory(await loadTenant(prisma, tenantId)) };
    }
    if (options.command === 'apply') {
      const manifest = JSON.parse(fs.readFileSync(options.manifest, 'utf8'));
      if (!options.execute) {
        const plan = planApply(await loadTenant(prisma, tenantId), manifest);
        return { dryRun: true, wouldGrant: plan.receipt.grantedModules, receipt: plan.receipt };
      }
      const receipt = await applyTenant(prisma, tenantId, manifest,
        (value) => writeAuditExclusive(options.receipt, value));
      return { dryRun: false, receipt };
    }
    const receipt = JSON.parse(fs.readFileSync(options.receipt, 'utf8'));
    if (!options.execute) {
      const plan = planRollback(await loadTenant(prisma, tenantId), receipt);
      return { dryRun: true, wouldRemove: plan.audit.removedModules, audit: plan.audit };
    }
    const audit = await rollbackTenant(prisma, tenantId, receipt,
      (value) => writeAuditExclusive(options['audit-file'], value));
    return { dryRun: false, audit };
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = {
  CHILD_MODULES,
  RepairError,
  settingsHash,
  inventory,
  planApply,
  planRollback,
  loadTenant,
  applyTenant,
  rollbackTenant,
  parseArgs,
  runCli,
};

if (require.main === module) {
  runCli().then((result) => console.log(JSON.stringify(result, null, 2))).catch((error) => {
    const known = error instanceof RepairError;
    console.error(JSON.stringify({
      error: known ? error.code : 'DATABASE_OR_FILE_OPERATION_FAILED',
      message: known ? error.message : 'Repair stopped. Inspect secure operator logs; tenant settings may be unchanged.',
    }));
    process.exitCode = 1;
  });
}
