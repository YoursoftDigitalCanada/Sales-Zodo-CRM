-- Preserve the access existing roles effectively had through compatibility
-- aliases. Runtime permission checks are exact after this migration, so a
-- tenant administrator can subsequently revoke one module without another
-- module silently restoring it on the next application restart.
CREATE TEMP TABLE "_rbac_legacy_grants" (
  "sourceCode" text NOT NULL,
  "targetCode" text NOT NULL
);

INSERT INTO "_rbac_legacy_grants" ("sourceCode", "targetCode") VALUES
  ('tasks.view', 'calls.view'),
  ('tasks.create', 'calls.create'),
  ('tasks.update', 'calls.update'),
  ('tasks.delete', 'calls.delete'),
  ('emails.view', 'email_templates.view'),
  ('emails.create', 'email_templates.create'),
  ('emails.send', 'email_templates.create'),
  ('emails.send', 'email_templates.update'),
  ('emails.delete', 'email_templates.delete'),
  ('emails.view', 'sequences.view'),
  ('emails.send', 'sequences.create'),
  ('emails.send', 'sequences.update'),
  ('emails.delete', 'sequences.delete'),
  ('invoices.view', 'payments.view'),
  ('bookkeeping.view', 'payments.view'),
  ('invoices.mark-paid', 'payments.create'),
  ('bookkeeping.create', 'payments.create'),
  ('invoices.update', 'payments.update'),
  ('bookkeeping.update', 'payments.update'),
  ('invoices.delete', 'payments.delete'),
  ('bookkeeping.delete', 'payments.delete'),
  ('analytics.view', 'reports.view'),
  ('bookkeeping.reports', 'reports.view'),
  ('analytics.export', 'reports.export'),
  ('bookkeeping.export', 'reports.export'),
  ('analytics.view', 'forecast.view'),
  ('projects.view', 'forecast.view'),
  ('lead-sources.view', 'forms.view'),
  ('leads.view', 'forms.view'),
  ('lead-sources.create', 'forms.create'),
  ('leads.create', 'forms.create'),
  ('lead-sources.update', 'forms.update'),
  ('leads.update', 'forms.update'),
  ('lead-sources.delete', 'forms.delete'),
  ('leads.delete', 'forms.delete'),
  ('lead-sources.update', 'forms.publish'),
  ('leads.update', 'forms.publish'),
  ('lead-sources.view', 'forms.analytics.view'),
  ('analytics.view', 'forms.analytics.view'),
  ('analytics.view', 'website_analytics.view'),
  ('tenants.view', 'subscriptions.view'),
  ('invoices.view', 'subscriptions.view'),
  ('tenants.create', 'subscriptions.create'),
  ('invoices.create', 'subscriptions.create'),
  ('tenants.update', 'subscriptions.update'),
  ('invoices.update', 'subscriptions.update'),
  ('tenants.delete', 'subscriptions.delete'),
  ('invoices.delete', 'subscriptions.delete'),
  ('settings.view', 'pricing_plans.view'),
  ('tenants.view', 'pricing_plans.view'),
  ('settings.update', 'pricing_plans.create'),
  ('tenants.create', 'pricing_plans.create'),
  ('settings.update', 'pricing_plans.update'),
  ('tenants.update', 'pricing_plans.update'),
  ('settings.update', 'pricing_plans.delete'),
  ('tenants.delete', 'pricing_plans.delete'),
  ('tasks.view', 'time-tracking.view'),
  ('tasks.create', 'time-tracking.create'),
  ('tasks.update', 'time-tracking.update'),
  ('tasks.delete', 'time-tracking.delete');

INSERT INTO "Permission" (
  "id", "code", "name", "description", "module", "action", "createdAt", "updatedAt"
)
SELECT DISTINCT
  gen_random_uuid()::text,
  "targetCode",
  "targetCode",
  'Sales CRM permission',
  split_part("targetCode", '.', 1),
  substring("targetCode" from position('.' in "targetCode") + 1),
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "_rbac_legacy_grants"
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" (
  "id", "roleId", "permissionId", "constraints", "createdAt"
)
SELECT DISTINCT ON (existing."roleId", target."id")
  gen_random_uuid()::text,
  existing."roleId",
  target."id",
  existing."constraints",
  CURRENT_TIMESTAMP
FROM "_rbac_legacy_grants" mapping
JOIN "Permission" source ON source."code" = mapping."sourceCode"
JOIN "Permission" target ON target."code" = mapping."targetCode"
JOIN "RolePermission" existing ON existing."permissionId" = source."id"
ORDER BY existing."roleId", target."id", mapping."sourceCode"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

DROP TABLE "_rbac_legacy_grants";
