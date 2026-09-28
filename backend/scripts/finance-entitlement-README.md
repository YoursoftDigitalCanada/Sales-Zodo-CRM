# Existing-tenant finance entitlement repair

This is an operator-reviewed repair for tenants created before the finance child-module gates. It changes only `Tenant.settings.enabledModules`. It never changes roles, permissions, plan, `availableModules`, or other settings. It has no all-tenants mode and never infers that an old `finance` flag meant every child product was purchased or enabled.

Do not run against production without separate deployment authorization, a tested backup, and a reviewed tenant agreement/settings record. First test against a sanitized local or dev snapshot. Set `DATABASE_URL` explicitly; the script does not load `.env` or print the URL.

## 1. Inventory one tenant

From `backend`:

```sh
DATABASE_URL="$DEV_DATABASE_URL" node scripts/finance-entitlement-repair.js inventory --tenant-id=<tenant-uuid>
```

The output contains only the tenant ID, status/tier, finance-child gate summary (including plan-unavailable and explicitly disabled children), conflicting signals, and a SHA-256 settings fingerprint. It never prints raw tenant settings or mail/payment secrets. Only `OLD_FINANCE_ONLY` without conflicting signals is eligible. `FINANCE_NOT_ENABLED`, `PARTIAL_GRANULAR_FINANCE`, invalid settings, suspended/cancelled tenants, and ambiguous selection signals require separate manual investigation.

## 2. Review every child module

Create a private JSON manifest, one per tenant, using the inventory fingerprint and status/tier. A reviewer must compare the tenant's agreement, prior product configuration, and intended access. Do not choose `enable` just because the old `finance` flag is present.

```json
{
  "version": 1,
  "tenantId": "<tenant-uuid>",
  "expectedSettingsHash": "<inventory-settingsHash>",
  "expectedTenantStatus": "ACTIVE",
  "expectedSubscriptionTier": "standard",
  "reviewedBy": "<reviewer-id>",
  "approvalRef": "<ticket-or-change-id>",
  "rationale": "<reason for the individual product decisions>",
  "decisions": {
    "invoices": "enable",
    "payments": "enable",
    "subscriptions": "keep_disabled",
    "pricing-plans": "keep_disabled",
    "bookkeeping": "keep_disabled"
  }
}
```

Every decision is mandatory. The script refuses grants listed in `settings.disabledModules` or excluded by `settings.availableModules`, and refuses contradictory top-level or onboarding module selections and `uiFeatures` signals. A manifest with no approved grants is a no-op and is rejected. A changed tenant fingerprint, status, or tier requires fresh review.

## 3. Dry-run, apply, and verify

```sh
DATABASE_URL="$DEV_DATABASE_URL" node scripts/finance-entitlement-repair.js apply --tenant-id=<tenant-uuid> --manifest=<reviewed-manifest.json>
DATABASE_URL="$DEV_DATABASE_URL" node scripts/finance-entitlement-repair.js apply --tenant-id=<tenant-uuid> --manifest=<reviewed-manifest.json> --receipt=<private-new-receipt.json> --execute
DATABASE_URL="$DEV_DATABASE_URL" node scripts/finance-entitlement-repair.js inventory --tenant-id=<tenant-uuid>
```

`--execute` is the only write mode. The receipt path must not exist and is created with owner-only permissions before the database update. The tenant row is locked while the fingerprint is checked and only reviewed children are appended. An `AuditLog` entry is written in the same database transaction as the tenant update, so only committed changes receive a database audit record. The receipt records only module names, tenant ID, approval metadata, and before/after fingerprints. Keep the manifest and receipt in restricted operator storage, not in Git.

If apply errors after creating a receipt, inspect the tenant's new inventory fingerprint. A receipt may exist even when the database transaction rolled back. Do not assume success or blindly retry; reconcile the receipt's `previousSettingsHash` and `resultSettingsHash` with the live inventory.

## 4. Dry-run and execute rollback

```sh
DATABASE_URL="$DEV_DATABASE_URL" node scripts/finance-entitlement-repair.js rollback --tenant-id=<tenant-uuid> --receipt=<apply-receipt.json>
DATABASE_URL="$DEV_DATABASE_URL" node scripts/finance-entitlement-repair.js rollback --tenant-id=<tenant-uuid> --receipt=<apply-receipt.json> --audit-file=<private-new-rollback-audit.json> --execute
```

Rollback removes only modules added by that exact receipt. It refuses to run if any tenant setting, status, or subscription tier changed after apply or if the receipt cannot reconstruct the previous settings. The rollback audit path must not exist and is written before the database update. If either operation stops on a stale fingerprint, investigate manually rather than overwriting intervening tenant configuration.

After a reviewed repair, verify the affected billing/timeline routes with a permitted test user and a denied user. Module entitlement does not grant resource permissions; both gates must pass. This repair does not remediate historical finance data or certify third-party integrations.
